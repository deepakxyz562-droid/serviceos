/**
 * Fieseros — Centralized Brand Configuration
 * ============================================
 *
 * Single source of truth for all brand-related strings: name, domain,
 * emails, subdomain conventions, and tagline.
 *
 * WHY THIS EXISTS:
 *   Previously "ServiceOS" / "serviceos.cc" were hardcoded across 250+
 *   files. A rebrand required touching every file. Now, any brand change
 *   is a 1-file edit here, and every importer picks it up.
 *
 * USAGE:
 *   import { BRAND } from '@/lib/brand';
 *   <h1>{BRAND.name}</h1>
 *   <a href={`mailto:${BRAND.emails.support}`}>Support</a>
 *   const url = BRAND.url; // https://fieseros.com
 *
 * NOTE:
 *   This file is imported by both server and client components. Keep it
 *   free of server-only imports (no fs, no database). It must be a pure
 *   data module so it can be tree-shaken into client bundles safely.
 */

export const BRAND = {
  /** Display name shown in UI, headers, titles. */
  name: 'Fieseros',

  /** Root domain (no protocol, no subdomain). */
  domain: 'fieseros.com',

  /** Full origin URL with protocol. Used for metadataBase, canonical, OG. */
  url: 'https://fieseros.com',

  /** Marketing tagline. */
  tagline: 'The Operating System for Service Businesses',

  /** Short description for meta tags. */
  description:
    'Fieseros — The Operating System for service businesses. Replace scattered texts, emails, and spreadsheets. Leads, dispatch, invoicing, and automated Email, SMS & Push operations.',

  /** Super-admin subdomain label (prepended to root domain). */
  adminSubdomain: 'admin',

  /** Full super-admin URL. */
  adminUrl: 'https://admin.fieseros.com',

  /**
   * Official email addresses. All inboxes should be created on the
   * fieseros.com mail provider (see infrastructure setup guide).
   *
   * NOTE: the contact form routes to these three addresses based on the
   * selected subject. `general`/`replyToEmail` are kept for backwards-
   * compatibility with existing transactional-email callers, but the
   * public contact-us page only advertises sales/support/admin.
   */
  emails: {
    sales: 'sales@fieseros.com',
    support: 'support@fieseros.com',
    admin: 'admin@fieseros.com',
    // Kept for backwards-compat with existing sendEmail callers (welcome
    // emails, invoice emails, etc.). Not advertised on the public site.
    general: 'hello@fieseros.com',
    notifications: 'notifications@fieseros.com',
  },

  /** Default from-email for transactional emails sent by the platform. */
  fromEmail: 'notifications@fieseros.com',

  /** Default reply-to for transactional emails. */
  replyToEmail: 'hello@fieseros.com',

  /** PWA / cache identifiers (must stay lowercase, no spaces). */
  cachePrefix: 'fieseros',
  syncTag: 'fieseros-sync',

  /** Social/profile URLs (update when profiles are created). */
  social: {
    twitter: 'https://twitter.com/fieseros',
    linkedin: 'https://linkedin.com/company/fieseros',
    github: 'https://github.com/fieseros',
  },

  /** Legal entity name (used in legal pages). */
  legalEntity: 'Fieseros, Inc.',

  /** Copyright line. */
  copyright: `© ${new Date().getFullYear()} Fieseros, Inc. All rights reserved.`,
} as const;

/**
 * FORMS_BRAND — Separate brand identity for the standalone AI Forms product.
 *
 * When a user's workspace has productType='forms', the UI uses FORMS_BRAND
 * instead of BRAND. This gives the standalone product its own identity
 * (name, tagline, domain) while sharing the same codebase.
 *
 * Per-workspace branding overrides are stored in Workspace.brandingJson
 * (JSON: {productName, logoUrl, primaryColor, domain, supportEmail}).
 * Use `resolveFormsBrand(workspace)` to merge FORMS_BRAND defaults with
 * per-workspace overrides.
 */
export const FORMS_BRAND = {
  /** Display name for the standalone Forms product. */
  name: 'Fieseros AI Forms',

  /** Tagline for the standalone product. */
  tagline: 'AI Agents + Smart Forms + Knowledge — for every business',

  /** Default subdomain for the standalone product. */
  subdomain: 'forms',

  /** Default domain (subdomain of the root). */
  domain: 'forms.fieseros.com',

  /** Primary brand color (Tailwind class-compatible hex). */
  primaryColor: '#10B981',

  /** Default support email (overridden by workspace.brandingJson.supportEmail). */
  supportEmail: 'forms-support@fieseros.com',

  /** Embed script URL. */
  embedScriptUrl: 'https://fieseros.com/embed/agent.js',

  /** Universal form embed URL. */
  formEmbedUrl: 'https://fieseros.com/embed.js',
} as const;

/**
 * Resolve the effective Forms brand for a workspace, merging FORMS_BRAND
 * defaults with any per-workspace overrides from brandingJson.
 *
 * Usage (server-side):
 *   import { resolveFormsBrand } from '@/lib/brand';
 *   const brand = resolveFormsBrand(workspace);
 *   // brand.name, brand.primaryColor, brand.supportEmail, etc.
 */
export function resolveFormsBrand(
  workspace: { name: string; brandingJson: string } | null
) {
  if (!workspace) return FORMS_BRAND;

  let overrides: Record<string, unknown> = {};
  try {
    overrides = JSON.parse(workspace.brandingJson || '{}');
  } catch {
    // ignore parse errors
  }

  return {
    ...FORMS_BRAND,
    ...(overrides.productName ? { name: String(overrides.productName) } : {}),
    ...(workspace.name ? { name: overrides.productName ? String(overrides.productName) : workspace.name } : {}),
    ...(overrides.primaryColor ? { primaryColor: String(overrides.primaryColor) } : {}),
    ...(overrides.supportEmail ? { supportEmail: String(overrides.supportEmail) } : {}),
    ...(overrides.domain ? { domain: String(overrides.domain) } : {}),
  };
}

/**
 * Convenience exports for the most commonly used fields.
 * Components can import { BRAND } or individual constants.
 */
export const BRAND_NAME = BRAND.name;
export const BRAND_DOMAIN = BRAND.domain;
export const BRAND_URL = BRAND.url;
export const BRAND_TAGLINE = BRAND.tagline;

/**
 * Get the root domain URL from env (production) or fallback to brand config.
 * Used by subdomain.ts and anywhere the app needs to know its own origin.
 *
 * Respects NEXT_PUBLIC_APP_URL so local dev / staging / preview deployments
 * can override the default production URL.
 */
export function getAppUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || BRAND.url;
}

/**
 * Returns true if the supplied host or hostname is an internal wildcard bind
 * address (`0.0.0.0` or `::`) that must never be emitted in public redirects.
 */
export function isInternalBindHost(hostOrHostname?: string | null): boolean {
  if (!hostOrHostname) return true;
  const trimmed = hostOrHostname.trim().toLowerCase();
  if (!trimmed || trimmed === '::') return true;
  const hostname = trimmed.startsWith('[')
    ? trimmed.replace(/^\[([^\]]+)\].*$/, '$1')
    : trimmed.split(':')[0];
  return hostname === '0.0.0.0' || hostname === '::';
}

/**
 * Resolve the public external origin (protocol + host) for an incoming request.
 * In Docker/Coolify standalone builds (`HOSTNAME=0.0.0.0`, `PORT=3000`),
 * `request.url` contains `0.0.0.0:3000` instead of the public host, so callers
 * constructing redirect URLs must use this helper instead of `new URL(..., request.url)`.
 */
export function getPublicOrigin(
  request?: { headers?: { get(name: string): string | null }; url?: string } | null,
  fallbackOrigin?: string,
): string {
  const defaultFallback = (fallbackOrigin || getAppUrl()).replace(/\/+$/, '');
  if (!request) return defaultFallback;

  const forwardedHost = request.headers?.get('x-forwarded-host')?.split(',')[0]?.trim() || '';
  const directHost = request.headers?.get('host')?.split(',')[0]?.trim() || '';
  const candidateHost =
    forwardedHost && !isInternalBindHost(forwardedHost)
      ? forwardedHost
      : directHost && !isInternalBindHost(directHost)
        ? directHost
        : '';

  const rawProto = request.headers?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const validProto = rawProto === 'http' || rawProto === 'https' ? rawProto : '';

  if (candidateHost) {
    const lowerHost = candidateHost.toLowerCase();
    const isLocalHost = lowerHost.startsWith('localhost') || lowerHost.startsWith('127.0.0.1');
    const proto = validProto || (isLocalHost ? 'http' : 'https');
    return `${proto}://${candidateHost}`.replace(/\/+$/, '');
  }

  if (request.url) {
    try {
      const parsed = new URL(request.url);
      if (!isInternalBindHost(parsed.hostname)) {
        const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        const proto = validProto || parsed.protocol.replace(/:$/, '') || (isLocalHost ? 'http' : 'https');
        return `${proto}://${parsed.host}`.replace(/\/+$/, '');
      }
    } catch {
      // fall through to defaultFallback
    }
  }

  return defaultFallback;
}

/**
 * Build a tenant subdomain URL.
 * @example buildTenantUrl('abc-plumbing') → 'https://abc-plumbing.fieseros.com'
 */
export function buildTenantUrl(tenantSlug: string): string {
  const appUrl = getAppUrl();
  const url = new URL(appUrl);
  return `${url.protocol}//${tenantSlug}.${url.host}`;
}

/**
 * Build the super-admin URL.
 * @example → 'https://admin.fieseros.com'
 */
export function buildAdminUrl(): string {
  const appUrl = getAppUrl();
  const url = new URL(appUrl);
  return `${url.protocol}//${BRAND.adminSubdomain}.${url.host}`;
}

function resolveCookieDomainForHost(rawHost: string): string | undefined {
  const host = rawHost.trim().toLowerCase().split(':')[0];
  if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return undefined;
  }
  // Product and www deployments on the canonical root domain share its apex cookie scope.
  if (host === BRAND.domain || host.endsWith(`.${BRAND.domain}`)) return `.${BRAND.domain}`;
  // Preview/standalone domains (including bgos.site) remain host-only unless explicitly configured.
  const configured = process.env.AUTH_COOKIE_DOMAIN?.replace(/^\./, '').toLowerCase();
  if (configured && (host === configured || host.endsWith(`.${configured}`))) return `.${configured}`;
  return undefined;
}

/**
 * Get the cookie domain that works across subdomains of the active host.
 * Accepts an incoming request (or host/URL) so deployments served from
 * standalone domains such as `bgos.site` emit host-only cookies instead
 * of `.fieseros.com` (which browsers on `bgos.site` reject).
 */
export function getCookieDomain(
  requestOrHost?:
    | { headers?: { get(name: string): string | null }; url?: string }
    | string
    | null,
): string | undefined {
  // DEV OVERRIDE: always return undefined in development so cookies work on
  // 127.0.0.1 / localhost without the .fieseros.com domain mismatch.
  if (process.env.NODE_ENV !== 'production') return undefined;

  if (typeof requestOrHost === 'string' && requestOrHost.trim()) {
    try {
      const host = requestOrHost.includes('://')
        ? new URL(requestOrHost).hostname
        : requestOrHost;
      return resolveCookieDomainForHost(host);
    } catch {
      return undefined;
    }
  }

  if (requestOrHost && typeof requestOrHost === 'object') {
    const forwardedHost =
      requestOrHost.headers?.get('x-forwarded-host') ||
      requestOrHost.headers?.get('host');
    if (forwardedHost) {
      const primaryHost = forwardedHost.split(',')[0].trim();
      if (primaryHost) return resolveCookieDomainForHost(primaryHost);
    }
    if (requestOrHost.url) {
      try {
        return resolveCookieDomainForHost(new URL(requestOrHost.url).hostname);
      } catch {
        return undefined;
      }
    }
  }

  const appUrl = getAppUrl();
  if (!appUrl) return undefined;
  try {
    return resolveCookieDomainForHost(new URL(appUrl).hostname);
  } catch {
    return undefined;
  }
}
