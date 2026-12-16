import { createHmac, timingSafeEqual } from 'crypto';

export interface WhatsappGbpConnectPayload {
  phone: string;
  name?: string;
  conciergeTenantId: string;
  exp: number;
}

function getSigningSecret(): string {
  return (
    process.env.JWT_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    'bgos-whatsapp-gbp-connect-fallback'
  );
}

/**
 * Create a short-lived (2h) HMAC-signed token for 1-tap Google Business Profile
 * OAuth from a BGOS WhatsApp Growth Concierge conversation.
 */
export function createWhatsappGbpConnectToken(input: {
  phone: string;
  name?: string;
  conciergeTenantId: string;
  ttlMs?: number;
}): string {
  const payload: WhatsappGbpConnectPayload = {
    phone: input.phone,
    name: input.name,
    conciergeTenantId: input.conciergeTenantId,
    exp: Date.now() + (input.ttlMs ?? 2 * 60 * 60 * 1000),
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyWhatsappGbpConnectToken(
  token: string,
): WhatsappGbpConnectPayload | null {
  try {
    const parts = (token || '').split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = createHmac('sha256', getSigningSecret())
      .update(body)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as WhatsappGbpConnectPayload;
    if (!decoded?.phone || !decoded?.conciergeTenantId || !decoded?.exp) return null;
    if (Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function buildWhatsappGbpConnectUrl(input: {
  phone: string;
  name?: string;
  conciergeTenantId: string;
}): string {
  const base = (process.env.BGOS_PUBLIC_URL || 'https://bgos.site').replace(/\/+$/, '');
  const token = createWhatsappGbpConnectToken(input);
  return `${base}/api/bgos/whatsapp-gbp-connect?token=${encodeURIComponent(token)}`;
}
