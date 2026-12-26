import { NextRequest, NextResponse } from 'next/server';
import { apiLimiter, getClientIp } from '@/lib/rate-limit';
import { generateRequestId } from '@/lib/logger';
import { BRAND, getPublicOrigin } from '@/lib/brand';
import { productForHostname } from '../shared/product-context';
import {
  extractBgosShortPathSlug,
  isBgosBusinessSubdomainHost,
  isBgosRootHost,
  isBgosStaticAssetPath,
} from '../shared/bgos-public-routes';
import { marketplaceRedirect } from '../shared/products';
import { bosIconRedirect, bgosIconRedirect } from '@/lib/bos-icons';
import { buildBgosSubdomainFaviconRewrite } from '@/lib/bgos/business-favicon-meta';

/**
 * Trial-expiry paywall middleware (server-side layer) + global API rate limit
 * + request-id injection for tracing.
 *
 * Three layers of paywall enforcement:
 *   1. Client overlay (TrialPaywallOverlay in app-layout.tsx) — UX layer
 *   2. This middleware — defense-in-depth API layer (rate limit + public-bypass)
 *   3. The route handlers themselves (call getAuthUser + check tenant planStatus)
 *
 * The primary plan-status blocking is done by:
 *   - The client overlay (polls /api/subscriptions every 60s)
 *   - The route handlers themselves (they call getAuthUser + check tenant planStatus)
 *
 * We intentionally do NOT do a DB lookup per request here — that would be
 * expensive and race-prone. The client overlay is the user-facing enforcement;
 * the route handlers are the API-level enforcement.
 *
 * NEW (Task 3-RL-LOG):
 *   - Every response (including static + public paths) gets an `X-Request-Id`
 *     header so clients and downstream services can correlate logs/traces.
 *   - All `/api/` routes (except health/cron/webhook exemptions) are gated by
 *     a global in-memory rate limit of 300 req/min/IP. Brute-force protection
 *     on auth routes themselves is enforced inside each auth route handler
 *     (authLimiter / passwordResetLimiter / otpLimiter — see @/lib/rate-limit).
 */
const PUBLIC_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/dev-login',
  '/api/auth/google',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
  '/api/cron/',
];

// Routes exempt from the global API rate limit. These are either:
//  - Polled frequently by LBs / monitors (/api/health)
//  - Invoked by external systems on their own schedules (/api/cron/*)
//  - Inbound webhooks where the external service retries on 429 indefinitely
//    and the upstream already enforces its own rate limiting (/api/webhook*,
//    /api/whatsapp/callback, /api/vapi/webhook, etc.)
const GLOBAL_LIMIT_EXEMPT = [
  '/api/health',
  '/api/cron/',
  '/api/webhook/',
  '/api/webhooks/',
  '/api/whatsapp/callback',
  '/api/payments/webhook', // Airwallex → our webhook receiver (retries on 5xx)
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

function isExemptFromGlobalLimit(pathname: string): boolean {
  return GLOBAL_LIMIT_EXEMPT.some((p) => pathname.startsWith(p));
}

/** Wrap NextResponse.next() with the X-Request-Id header so clients/tracers see it. */
function nextWithRequestId(requestId: string, extraHeaders?: Record<string, string>, appProduct?: string): NextResponse {
  const response = NextResponse.next();
  response.headers.set('X-Request-Id', requestId);
  if (appProduct) {
    response.headers.set('x-app-product', appProduct);
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      response.headers.set(k, v);
    }
  }

  // ── CORS for local development ──────────────────────────────────────
  // When the Expo mobile app (localhost:8081) or any local dev tool calls
  // the API (localhost:3000), the browser blocks cross-origin requests
  // unless we return Access-Control-Allow-Origin. In production, Caddy
  // handles CORS at the edge — this only runs for local dev.
  if (process.env.NODE_ENV !== 'production') {
    response.headers.set('Access-Control-Allow-Origin', '*');
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cron-Secret, x-cron-secret');
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  }

  return response;
}

/**
 * Scanner & exploit probe blocker.
 * Common malicious paths probed by automated vulnerability bots and crawlers.
 */
const BLOCKED_PATH_PREFIXES = [
  '/.env',
  '/.git',
  '/.aws',
  '/.ssh',
  '/.svn',
  '/.ds_store',
  '/wp-admin',
  '/wp-login',
  '/wp-content',
  '/wp-includes',
  '/wp-config',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/pma',
  '/myadmin',
  '/adminer',
  '/actuator',
  '/solr',
  '/cgi-bin',
];

export function isMaliciousProbe(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  for (const prefix of BLOCKED_PATH_PREFIXES) {
    if (lower === prefix || lower.startsWith(prefix + '/') || lower.startsWith(prefix + '.')) {
      return true;
    }
  }
  // Block any non-whitelisted script extensions (.php, .asp, .jsp, etc.)
  // Except downloads of our official WordPress plugin under /downloads/
  if (
    !lower.startsWith('/downloads/') &&
    /\.(php|asp|aspx|jsp|cgi|sql|bak|save|old)(\/|$)/i.test(lower)
  ) {
    return true;
  }
  return false;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── 0. Scanner & exploit probe blocker ───────────────────────────────
  // Terminate malicious crawler probes (.env, .git, wp-admin, xmlrpc, etc.)
  // immediately with a lightweight 404 before any routing, redirect, or DB overhead.
  if (isMaliciousProbe(pathname)) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  // ── Canonical-host redirect ────────────────────────────────────────────
  //
  // SECURITY: Force every request to the canonical app host (fieseros.com).
  // This is the primary defense against the
  // `https://serviceos.cc/?google_login=success` bug: even if a user lands
  // on a stale/parked alias domain (serviceos.cc, www.serviceos.cc, an old
  // preview domain, etc.), they are 308-redirected to the canonical host
  // BEFORE any page renders or any OAuth flow starts. This ensures:
  //   - Session cookies bind to the canonical domain (.fieseros.com)
  //   - `window.location.origin` in client code returns the canonical host
  //   - OAuth round-trips use the canonical redirect URI
  //   - SEO consolidates link equity on the canonical host
  //
  // The canonical host is derived from `NEXT_PUBLIC_APP_URL` (env var, set
  // in production) with a fallback to `BRAND.domain` (`fieseros.com`) for
  // local dev where the env var may not be set.
  //
  // Skipped for:
  //   - localhost / 127.0.0.1 / IP literals (dev)
  //   - Vercel/Netlify preview domains (*.vercel.app, *.netlify.app) —
  //     these are deployment previews and should not be redirected.
  //   - Static assets + _next internals (handled below)
  //   - Webhook paths (POST requests with non-GET methods are never
  //     redirectable anyway; webhooks shouldn't be redirected)
  const host = request.headers.get('host') || '';
  const canonicalHost = (() => {
    try {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || `https://${BRAND.domain}`;
      return new URL(appUrl).hostname;
    } catch {
      return BRAND.domain;
    }
  })();

  const isPreviewDomain =
    host.endsWith('.vercel.app') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.preview.fieseros.com');

  const isRawIp = /^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(host);

  // In production, reject raw IP access (scanners probing server IP directly without Cloudflare)
  if (process.env.NODE_ENV === 'production' && isRawIp) {
    return new NextResponse('Direct IP access forbidden', {
      status: 403,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  const isLocal =
    !host ||
    host.startsWith('localhost') ||
    host.startsWith('127.0.0.1') ||
    (process.env.NODE_ENV !== 'production' && isRawIp);

  // If strict Cloudflare proxy enforcement is enabled, reject production traffic without Cloudflare headers
  if (process.env.REQUIRE_CLOUDFLARE_PROXY === 'true' && process.env.NODE_ENV === 'production') {
    const cfRay = request.headers.get('cf-ray');
    if (!cfRay && !isLocal && !pathname.startsWith('/api/health')) {
      return new NextResponse('Direct origin access forbidden', {
        status: 403,
        headers: { 'Content-Type': 'text/plain' },
      });
    }
  }

  // If someone requests /quote-flow directly on fieseros.com, redirect to quoteflow.fieseros.com
  const lowerHost = host.toLowerCase().split(':')[0];
  if (
    (lowerHost === 'fieseros.com' || lowerHost === 'www.fieseros.com') &&
    pathname.startsWith('/quote-flow')
  ) {
    const targetPath = pathname === '/quote-flow' ? '/' : pathname.replace(/^\/quote-flow/, '');
    const redirectUrl = new URL(targetPath || '/', 'https://quoteflow.fieseros.com');
    redirectUrl.search = request.nextUrl.search;
    return NextResponse.redirect(redirectUrl, { status: 307 });
  }

  if (lowerHost === 'marketplace.fieseros.com' && ['GET', 'HEAD'].includes(request.method)
      && !pathname.startsWith('/api/') && !pathname.startsWith('/_next/')) {
    return NextResponse.redirect(marketplaceRedirect(pathname, request.nextUrl.search), 308);
  }

  const appProduct = productForHostname(lowerHost);

  // ── BGOS Host-Aware robots.txt & XML Sitemaps ──────────────────────────────
  if (
    (isBgosRootHost(lowerHost) || isBgosBusinessSubdomainHost(lowerHost)) &&
    ['GET', 'HEAD'].includes(request.method)
  ) {
    const bgosXmlRewriteMap: Record<string, string> = {
      '/robots.txt': '/bgos-robots.txt',
      '/sitemap.xml': '/bgos-sitemap.xml',
      '/sitemap-pages.xml': '/bgos-sitemap-pages.xml',
      '/sitemap-businesses.xml': '/bgos-sitemap-businesses.xml',
    };
    const targetXmlPath = bgosXmlRewriteMap[pathname.toLowerCase()];
    if (targetXmlPath) {
      const url = request.nextUrl.clone();
      url.pathname = targetXmlPath;
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
  }

  // ── BGOS Clean Subdomain Routing: https://<slug>.bgos.site -> /b/<slug> ────
  const isBgosSubdomain = isBgosBusinessSubdomainHost(lowerHost);

  if (isBgosSubdomain && ['GET', 'HEAD'].includes(request.method)) {
    const slug = lowerHost.replace(/\.bgos\.site$/, '').replace(/^www\./, '');
    const subdomainIconRewrite = slug ? buildBgosSubdomainFaviconRewrite(slug, pathname) : null;
    if (subdomainIconRewrite) {
      const url = request.nextUrl.clone();
      const targetUrl = new URL(subdomainIconRewrite, request.url);
      url.pathname = targetUrl.pathname;
      url.search = targetUrl.search;
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
    if (
      slug &&
      !pathname.startsWith('/bgos/') &&
      !pathname.startsWith('/bos/') &&
      !pathname.startsWith('/images/') &&
      !isBgosStaticAssetPath(pathname)
    ) {
      const url = request.nextUrl.clone();
      if (pathname === '/store' || pathname.startsWith('/store/')) {
        const subSuffix = pathname === '/store' ? '' : pathname.slice('/store'.length);
        url.pathname = `/store/${slug}${subSuffix}`;
      } else {
        url.pathname = pathname === '/' || pathname === '' ? `/b/${slug}` : (pathname.startsWith('/b/') ? pathname : `/b/${slug}${pathname}`);
      }
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
  }

  // ── BGOS Clean Short Path Routing: https://bgos.site/<slug>[/subpath] -> /b/<slug>[/subpath] ────
  if (
    isBgosRootHost(lowerHost) &&
    ['GET', 'HEAD'].includes(request.method) &&
    pathname !== '/'
  ) {
    // Never rewrite static assets (files with extensions) or framework chunks —
    // BUT check favicon/icon paths FIRST so bgos.site/favicon.ico routes to
    // /bgos/favicon.ico (the BGOS mascot) rather than falling through to the
    // default Next.js src/app/favicon.ico (the Fieseros favicon).
    if (isBgosStaticAssetPath(pathname)) {
      const iconDest = bgosIconRedirect('bgos', pathname);
      if (iconDest && ['GET', 'HEAD'].includes(request.method)) {
        const iconResponse = NextResponse.redirect(new URL(iconDest, getPublicOrigin(request)), 307);
        iconResponse.headers.set('Cache-Control', 'no-store');
        return iconResponse;
      }
      // Allow Next.js static asset handler to serve all other static files directly
      return NextResponse.next();
    }

    // Menu-wise BGOS marketing routes (keep Fieseros /pricing, /features, etc. isolated)
    const cleanRootPath = pathname.replace(/\/+$/, '').toLowerCase() || '/';
    // Direct auth / contact / legal aliases on bgos.site
    if (cleanRootPath === '/contact') {
      const url = request.nextUrl.clone();
      url.pathname = '/bgos-site/contact-us';
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
    if (cleanRootPath === '/terms' || cleanRootPath === '/terms-of-service') {
      const url = request.nextUrl.clone();
      url.pathname = '/bgos-site/terms-of-service';
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
    if (cleanRootPath === '/privacy' || cleanRootPath === '/privacy-policy') {
      const url = request.nextUrl.clone();
      url.pathname = '/bgos-site/privacy-policy';
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
    if (cleanRootPath === '/signup' || cleanRootPath === '/login') {
      const redirectUrl = new URL('/app', getPublicOrigin(request));
      for (const [k, v] of request.nextUrl.searchParams.entries()) {
        redirectUrl.searchParams.set(k, v);
      }
      redirectUrl.searchParams.set('product', 'bgos');
      redirectUrl.searchParams.set('auth', cleanRootPath === '/signup' ? 'register' : 'login');
      return NextResponse.redirect(redirectUrl, 307);
    }

    const bgosMarketingRoutes = new Set([
      '/pricing',
      '/features',
      '/industries',
      '/about',
      '/contact-us',
      '/link-in-bio',
      '/linktree-alternative',
      '/tools',
      '/blog',
      '/comparisons',
      '/guides',
      '/developers',
      '/ai-assistants',
      '/agencies',
      '/freelancers',
      '/affiliate',
      '/marketing-dictionary',
      '/local-seo',
      '/templates',
    ]);
    const isBgosMarketingNestedRoute =
      cleanRootPath.startsWith('/tools/') ||
      cleanRootPath.startsWith('/blog/') ||
      cleanRootPath.startsWith('/comparisons/') ||
      cleanRootPath.startsWith('/guides/') ||
      cleanRootPath.startsWith('/features/') ||
      cleanRootPath.startsWith('/industries/') ||
      cleanRootPath.startsWith('/local-seo/') ||
      cleanRootPath.startsWith('/templates/');
    if (bgosMarketingRoutes.has(cleanRootPath) || isBgosMarketingNestedRoute) {
      const url = request.nextUrl.clone();
      url.pathname = `/bgos-site${cleanRootPath}`;
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }

    // Keep critical OAuth/WhatsApp/Download bridge routes explicitly listed here alongside BGOS_RESERVED_SLUGS
    const BGOS_PROXY_RESERVED = new Set([
      'whatsapp-connect',
      'download',
      'r',
      'c',
      'contact',
      'contact-us',
      'terms',
      'terms-of-service',
      'privacy',
      'privacy-policy',
      'signup',
      'login',
    ]);
    const shortMatch = extractBgosShortPathSlug(pathname, BGOS_PROXY_RESERVED);
    if (shortMatch) {
      const { slug: slugCandidate, subPath } = shortMatch;
      const url = request.nextUrl.clone();
      if (subPath === '/book' || subPath.startsWith('/book/')) {
        url.pathname = `/b/${slugCandidate}/book${subPath.replace(/^\/book/, '')}`;
      } else {
        url.pathname = `/b/${slugCandidate}${subPath}`;
      }
      const response = NextResponse.rewrite(url);
      response.headers.set('x-app-product', 'bgos');
      response.headers.set('X-Request-Id', generateRequestId());
      return response;
    }
  }

  // Serve the same BGOS entry in the core production build and standalone app.
  // Its page preserves authentication query parameters by forwarding them to /app.
  if (isBgosRootHost(lowerHost) && pathname === '/' && ['GET', 'HEAD'].includes(request.method)) {
    const url = request.nextUrl.clone();
    url.pathname = '/bgos-home';
    const response = NextResponse.rewrite(url);
    response.headers.set('x-app-product', appProduct);
    response.headers.set('X-Request-Id', generateRequestId());
    return response;
  }
  // Keep the BOS public entry consistent on core and standalone deployments.
  if (appProduct === 'bos' && pathname === '/' && !request.nextUrl.searchParams.has('auth')) {
    const url = request.nextUrl.clone();
    url.pathname = '/bos-home';
    return NextResponse.rewrite(url);
  }
  const productIcon = bosIconRedirect(appProduct, pathname) || bgosIconRedirect(appProduct, pathname);
  if (productIcon && ['GET', 'HEAD'].includes(request.method)) {
    const response = NextResponse.redirect(new URL(productIcon, getPublicOrigin(request)), 307);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  if (appProduct === 'quoteflow' && pathname === '/') {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = '/quote-flow';
    const response = NextResponse.rewrite(rewriteUrl);
    response.headers.set('x-app-product', appProduct);
    return response;
  }

  // Any host on the canonical root domain is allowed (fieseros.com,
  // admin.fieseros.com, {tenant}.fieseros.com, www.fieseros.com, etc.).
  // This preserves multi-tenant routing — only NON-fieseros hosts
  // (e.g. serviceos.cc) get redirected.
  const isCanonicalRootDomain =
    host === canonicalHost ||
    host === BRAND.domain ||
    host.endsWith(`.${BRAND.domain}`) ||
    lowerHost === 'bgos.site' ||
    lowerHost.endsWith('.bgos.site') ||
    lowerHost === 'bgos.app' ||
    lowerHost.endsWith('.bgos.app');

  if (
    process.env.ENABLE_CANONICAL_REDIRECT === 'true' &&
    host &&
    !isCanonicalRootDomain &&
    !isLocal &&
    !isPreviewDomain &&
    request.method === 'GET' &&
    !pathname.startsWith('/api/webhook') &&
    !pathname.startsWith('/api/webhooks') &&
    !pathname.startsWith('/api/whatsapp/callback') &&
    !pathname.startsWith('/api/cron')
  ) {
    const canonicalUrl = new URL(request.url);
    canonicalUrl.hostname = canonicalHost;
    canonicalUrl.port = '';
    canonicalUrl.protocol = 'https';
    const response = NextResponse.redirect(canonicalUrl, 308);
    response.headers.set('X-Request-Id', request.headers.get('x-request-id') || generateRequestId());
    return response;
  }

  // Generate / propagate request ID for tracing. We do this FIRST so that even
  // requests that bypass rate limiting (static assets, public paths) still get
  // a correlation ID on the response.
  const requestId =
    request.headers.get('x-request-id') || generateRequestId();

  // ── CORS preflight for local development ──────────────────────────────
  // Handle OPTIONS requests immediately (don't pass through to route handlers)
  if (request.method === 'OPTIONS' && pathname.startsWith('/api/') && process.env.NODE_ENV !== 'production') {
    return new NextResponse(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Cron-Secret, x-cron-secret',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  // Always allow static assets and Next.js internals (no rate limit on these).
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return nextWithRequestId(requestId);
  }

  // Global API rate limit (300/min per IP) — applies to ALL /api/ routes
  // including public auth paths, EXCEPT the explicitly exempt ones
  // (health/cron/webhook — these are either polled by LBs or invoked by
  // external systems on their own schedules with their own retry behavior).
  //
  // NOTE: per-route brute-force protection on /api/auth/* is enforced inside
  // each auth route handler (authLimiter / passwordResetLimiter / otpLimiter).
  // This global limit is a coarse defense-in-depth ceiling on overall API
  // request volume per IP.
  if (pathname.startsWith('/api/') && !isExemptFromGlobalLimit(pathname)) {
    const ip = getClientIp(request);
    // Key authenticated callers by a fast hash of their bearer token / session cookie
    // so users behind shared mobile carrier CGNAT IPs don't share one global bucket.
    const authHeader = request.headers.get('authorization');
    const sessionCookie =
      request.cookies.get('auth-token')?.value ||
      request.cookies.get('bgos_session')?.value ||
      request.cookies.get('__session')?.value;
    const rawCred =
      (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') ||
      sessionCookie ||
      '';
    let rateKey = `ip:${ip}`;
    if (rawCred.length > 8) {
      let h = 2166136261;
      const start = Math.max(0, rawCred.length - 64);
      for (let i = start; i < rawCred.length; i++) {
        h ^= rawCred.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      rateKey = `tok:${(h >>> 0).toString(36)}`;
    }
    const rl = apiLimiter.check(rateKey);
    if (!rl.success) {
      const retryAfter = Math.ceil((rl.resetAtMs - Date.now()) / 1000);
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.', requestId },
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(Math.max(retryAfter, 1)),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(Math.floor(rl.resetAtMs / 1000)),
            'X-Request-Id': requestId,
          },
        },
      );
    }
    // Attach rate limit info as headers for observability.
    return nextWithRequestId(requestId, {
      'X-RateLimit-Remaining': String(rl.remaining),
      'X-RateLimit-Reset': String(Math.floor(rl.resetAtMs / 1000)),
    });
  }

  // ── GeoIP injection for /marketplace ───────────────────────────────────
  //
  // The marketplace page needs the visitor's country to filter providers by
  // region. Previously, the page called `headers()` to read `x-vercel-ip-country`
  // — but `headers()` forces dynamic rendering, defeating `revalidate = 30`
  // and Vercel Edge CDN caching.
  //
  // Here in the proxy (edge), we read the GeoIP headers (free, no config) and
  // inject `?_geo=XX` via NextResponse.rewrite(). The page then reads
  // `searchParams._geo` (a static value) instead of `headers()`, allowing the
  // full HTML to be CDN-cached. Each country gets its own cache variant.
  if (pathname === '/marketplace' && !request.nextUrl.searchParams.has('_geo')) {
    const country =
      request.headers.get('x-vercel-ip-country') ||
      request.headers.get('cf-ipcountry') ||
      request.headers.get('x-country-code') ||
      '';
    if (country) {
      const url = request.nextUrl.clone();
      url.searchParams.set('_geo', country.trim().toUpperCase().substring(0, 2));
      const response = NextResponse.rewrite(url);
      response.headers.set('X-Request-Id', requestId);
      return response;
    }
  }

  // ── CORS for local development (mobile app on localhost:8081) ──────────
  // When developing the Expo mobile app locally, the app runs on
  // localhost:8081 and makes API requests to localhost:3000. The browser
  // blocks these cross-origin requests unless we return CORS headers.
  // In production, the Caddy reverse proxy handles CORS at the edge.
  if (isLocal && pathname.startsWith('/api/')) {
    const origin = request.headers.get('origin');
    if (origin) {
      // Allow any localhost origin (mobile app, web dev, etc.)
      const isLocalOrigin =
        origin.includes('localhost') ||
        origin.includes('127.0.0.1') ||
        origin.includes('192.168.') ||
        origin.includes('10.0.');

      if (isLocalOrigin) {
        // Handle OPTIONS preflight
        if (request.method === 'OPTIONS') {
          const preflightResponse = new NextResponse(null, { status: 204 });
          preflightResponse.headers.set('Access-Control-Allow-Origin', origin);
          preflightResponse.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
          preflightResponse.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cron-Secret, x-cron-secret, X-Device-Country, X-Device-Timezone');
          preflightResponse.headers.set('Access-Control-Allow-Credentials', 'true');
          preflightResponse.headers.set('Access-Control-Max-Age', '86400');
          preflightResponse.headers.set('X-Request-Id', requestId);
          return preflightResponse;
        }

        // For non-OPTIONS requests, add CORS headers to the response
        const response = nextWithRequestId(requestId, {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Credentials': 'true',
        });
        return response;
      }
    }
  }

  // Non-API, non-static route (e.g. a page) or an exempt API route (health,
  // cron, webhook) — pass through with the request ID only.
  // (PUBLIC_PATHS is preserved as a marker for future auth-gating logic; the
  // actual auth checks happen inside each route handler via getAuthUser().)
  return nextWithRequestId(requestId, undefined, appProduct);
}

export const config = {
  // Exclude large multipart upload endpoints from proxy body buffering so videos (>15MB)
  // stream directly to their Route Handlers without truncation, while keeping /presign protected.
  matcher: ['/((?!_next/static|_next/image|api/omnichannel/upload$|api/upload$).*)'],
};
