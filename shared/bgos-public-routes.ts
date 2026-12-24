/**
 * Shared BGOS Public Business Route & Host Helpers
 * =================================================
 * Single source of truth for identifying BGOS subscriber public business pages
 * across Edge/Proxy rewrites (`src/proxy.ts`), slug validation (`bgos-slug-service.ts`),
 * and client UI behavior (`CookieConsentBanner`).
 */

export const BGOS_RESERVED_SLUGS = new Set([
  'api',
  '_next',
  'b',
  'app',
  'open',
  'login',
  'recover',
  'setup',
  'terms',
  'privacy',
  'terms-of-service',
  'privacy-policy',
  'cookie-policy',
  'data-deletion',
  'auth',
  'auth-callback',
  'gbp-callback',
  'whatsapp-connect',
  'inbox',
  'bgos-home',
  'bos-home',
  'quote-flow',
  'marketplace',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'images',
  'uploads',
  'assets',
  'static',
  'admin',
  'dashboard',
  'settings',
  'help',
  'pricing',
  'report',
  'book',
  'checkout',
  'pay',
  'payment',
  'payments',
  'billing',
  'my-plan',
  'orders',
  'cart',
  'subscribe',
  'subscription',
  'subscriptions',
  'plan',
  'plans',
  'verify-payment',
  'create-order',
  'razorpay-demo',
  'signup',
  'register',
  'logout',
  'verify',
  'requests',
  'bookings',
  'customer',
  'employee',
  'pro',
  'superadmin',
  'health',
  'healthz',
  'ping',
  'docs',
  'portal',
  'store',
  'manifest.json',
  'not-found',
  'intake',
  'agent',
  'chatbot',
  'form',
  'forms',
  'request',
  'r',
  'tools',
  'blog',
  'ai-agent',
  'ai-employee',
  'features',
  'industries',
  'about',
  'contact',
  'contact-us',
  'link-in-bio',
  'linktree-alternative',
  'agencies',
  'freelancers',
  'affiliate',
  'marketing-dictionary',
  'local-seo',
  'templates',
  'ai-assistants',
  'developers',
  'comparisons',
  'guides',
  'sitemap-pages.xml',
  'sitemap-industries.xml',
  'sitemap-blog.xml',
  'sitemap-businesses.xml',
  'bgos-site',
  'bgos-robots.txt',
  'bgos-sitemap.xml',
  'bgos-sitemap-pages.xml',
  'bgos-sitemap-businesses.xml',
]);

export function normalizeBgosHost(hostOrHostname: string): string {
  return (hostOrHostname || '').trim().toLowerCase().split(':')[0];
}

export function isBgosRootHost(hostOrHostname: string): boolean {
  const host = normalizeBgosHost(hostOrHostname);
  return host === 'bgos.site' || host === 'www.bgos.site';
}

export function isBgosBusinessSubdomainHost(hostOrHostname: string): boolean {
  const host = normalizeBgosHost(hostOrHostname);
  return (
    host.endsWith('.bgos.site') &&
    host !== 'bgos.site' &&
    host !== 'www.bgos.site' &&
    !host.startsWith('api.') &&
    !host.startsWith('admin.') &&
    !host.startsWith('app.') &&
    !host.startsWith('checkout.') &&
    !host.startsWith('billing.') &&
    !host.startsWith('pay.')
  );
}

export function isBgosStaticAssetPath(pathname: string): boolean {
  if (
    pathname.toLowerCase() === '/llms.txt' ||
    /^\/[a-zA-Z0-9_-]+\/llms\.txt$/i.test(pathname)
  ) {
    return false;
  }
  return (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/api/') ||
    pathname.includes('.') ||
    /\.[a-zA-Z0-9]+$/.test(pathname)
  );
}

export function extractBgosShortPathSlug(
  pathname: string,
  extraReserved?: Set<string>,
): { slug: string; subPath: string } | null {
  if (!pathname || pathname === '/' || isBgosStaticAssetPath(pathname)) {
    return null;
  }
  const match = pathname.match(/^\/([a-zA-Z0-9_-]+)(\/.*)?$/);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  if (BGOS_RESERVED_SLUGS.has(slug) || extraReserved?.has(slug)) {
    return null;
  }
  return { slug, subPath: match[2] || '' };
}

export function isBgosPublicBusinessShortPath(params: {
  host?: string | null;
  pathname?: string | null;
}): boolean {
  const host = params.host || '';
  const pathname = params.pathname || '';
  return isBgosRootHost(host) && extractBgosShortPathSlug(pathname) !== null;
}

export function shouldSuppressCookieConsent(params: {
  host?: string | null;
  pathname?: string | null;
  search?: string | null;
  hasSubscriberDomMarker?: boolean;
}): boolean {
  if (params.hasSubscriberDomMarker) return true;

  const host = params.host || '';
  const path = (params.pathname || '').toLowerCase();
  const search = (params.search || '').toLowerCase();

  // Hide on the cookie policy page itself — the user is already reading it.
  if (path === '/cookie-policy') return true;

  // Never show on checkout, payment, mobile app flows, direct /b/ routes, or subscriber booking pages
  if (
    path.startsWith('/checkout') ||
    path === '/b' ||
    path.startsWith('/b/') ||
    path === '/book' ||
    path.startsWith('/book/') ||
    search.includes('product=bgos') ||
    search.includes('from=mobile')
  ) {
    return true;
  }

  // Subscriber business pages routed cleanly on *.bgos.site or bgos.site/<slug>
  if (isBgosBusinessSubdomainHost(host)) return true;
  if (isBgosPublicBusinessShortPath({ host, pathname: path })) return true;

  return false;
}
