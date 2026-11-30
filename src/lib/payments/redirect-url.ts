export interface ExternalProductUiMeta {
  product: string;
  brandName: string;
  checkoutTitle: string;
  subtitle: string;
  returnLabel: string;
  allowedSchemes: string[];
  allowedHosts: string[];
}

const EXTERNAL_PRODUCT_UI: Record<string, ExternalProductUiMeta> = {
  waiterx: {
    product: 'waiterx',
    brandName: 'WaiterX',
    checkoutTitle: 'WaiterX Secure Checkout',
    subtitle: 'One-Time Order Payment · UPI, Cards & Netbanking',
    returnLabel: 'Return to WaiterX',
    allowedSchemes: ['waiterx:'],
    allowedHosts: ['saariv.com', 'api.saariv.com', 'waiterx.app', 'waiterx.in'],
  },
};

export function normalizeCheckoutProduct(raw?: string | null): string {
  const normalized = (raw || '').trim().toLowerCase();
  return normalized || 'bgos';
}

export function getExternalProductUiMeta(product?: string | null): ExternalProductUiMeta | null {
  const normalized = normalizeCheckoutProduct(product);
  if (normalized === 'bgos') return null;
  return EXTERNAL_PRODUCT_UI[normalized] || null;
}

function isAllowedHost(hostname: string, allowedHosts: string[]): boolean {
  const lower = hostname.toLowerCase();
  return allowedHosts.some((allowed) => lower === allowed || lower.endsWith(`.${allowed}`));
}

/**
 * Validates `redirectUrl` against an explicit product allowlist to block open redirects,
 * then appends `orderId` and `status` cleanly while preserving existing query params.
 */
export function buildSafeExternalRedirectUrl(params: {
  redirectUrl?: string | null;
  product?: string | null;
  orderId?: string | null;
  status: 'success' | 'failed';
}): string | null {
  const raw = (params.redirectUrl || '').trim();
  if (!raw) return null;

  const meta = getExternalProductUiMeta(params.product);
  if (!meta) return null;

  try {
    const parsed = new URL(raw);
    const protocol = parsed.protocol.toLowerCase();
    const isCustomScheme = meta.allowedSchemes.includes(protocol);
    const isLocalDev =
      process.env.NODE_ENV !== 'production' &&
      (protocol === 'http:' || protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    const isAllowedHttps =
      protocol === 'https:' && isAllowedHost(parsed.hostname, meta.allowedHosts);

    if (!isCustomScheme && !isAllowedHttps && !isLocalDev) {
      return null;
    }

    if (params.orderId && params.orderId.trim()) {
      parsed.searchParams.set('orderId', params.orderId.trim());
    }
    parsed.searchParams.set('status', params.status);
    return parsed.toString();
  } catch {
    return null;
  }
}
