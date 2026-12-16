import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { generateSlug, generateToken, getAppUrl, hashPassword } from '@/lib/auth';
import { verifyWhatsappGbpConnectToken } from '@/lib/bgos/whatsapp-gbp-token';
import { buildPhoneVariants, resolveBestPhoneUser } from '@/lib/phone-account-lookup';
import { ensureBgosTenantAndWorkspace } from '@/lib/bgos-mobile-account';
import { randomBytes } from 'crypto';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/whatsapp-gbp-connect?token=<hmac_token>
 *
 * 1-tap bridge from BGOS WhatsApp Growth Concierge into Google Business Profile OAuth.
 * First looks up any existing BGOS user/tenant matching this phone number (to prevent
 * duplicate accounts for subscribers); otherwise provisions a unified phone-backed User +
 * Tenant + Workspace usable directly with Phone OTP in the app/web.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') || '';
  const payload = verifyWhatsappGbpConnectToken(token);

  if (!payload) {
    return new NextResponse(
      `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Link Expired</title></head>
      <body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc">
        <div style="max-width:420px;padding:28px;background:#fff;border-radius:16px;box-shadow:0 4px 20px rgba(0,0,0,0.08);text-align:center">
          <h2 style="margin:0 0 8px;color:#0f172a">Link Expired</h2>
          <p style="margin:0;color:#475569;font-size:14px">Please reply <b>"Shuru karte hain"</b> on WhatsApp to get a fresh Google connect link.</p>
        </div>
      </body></html>`,
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }

  const { tenDigits, cleanDigits, e164 } = buildPhoneVariants(payload.phone);
  const canonicalSyntheticEmail = `phone_${tenDigits || cleanDigits}@bgos.site`;
  const displayName = (payload.name || 'Business Owner').trim();

  // 1. Reuse existing user/subscriber matching this phone number (prevents duplicates)
  const phoneLookup = await resolveBestPhoneUser({
    phoneNumber: payload.phone,
    includeSocialFallback: true,
  }).catch(() => null);

  let user: { id: string; email: string; name: string | null; role: string; tenantId: string | null; phone?: string | null } | null =
    phoneLookup?.user || null;

  if (!user) {
    user = await db.user
      .findFirst({
        where: {
          OR: [
            { email: canonicalSyntheticEmail },
            ...(cleanDigits && cleanDigits !== tenDigits
              ? [{ email: `phone_${cleanDigits}@bgos.site` }]
              : []),
          ],
        },
        select: { id: true, email: true, name: true, role: true, tenantId: true, phone: true },
      })
      .catch(() => null);
  }

  if (!user) {
    const baseSlug = `${generateSlug(displayName || 'business')}-${(tenDigits || cleanDigits).slice(-4) || 'bgos'}`;
    let slug = baseSlug;
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = await db.tenant
        .findFirst({ where: { OR: [{ slug }, { publicSlug: slug }] }, select: { id: true } })
        .catch(() => null);
      if (!exists) break;
      slug = `${baseSlug}-${randomBytes(2).toString('hex')}`;
    }

    const tenant = await db.tenant.create({
      data: {
        name: displayName === 'Business Owner' ? `Business ${(tenDigits || cleanDigits).slice(-4)}` : displayName,
        slug,
        publicSlug: slug,
        publicProfileEnabled: true,
        signupMode: 'bgos',
        email: canonicalSyntheticEmail,
        phone: e164,
        whatsappPhone: e164,
      },
      select: { id: true },
    });

    const randomPass = await hashPassword(randomBytes(24).toString('hex'));
    user = await db.user.create({
      data: {
        email: canonicalSyntheticEmail,
        name: displayName,
        phone: e164,
        passwordHash: randomPass,
        role: 'owner',
        authProvider: 'whatsapp',
        isActive: true,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        tenantId: tenant.id,
      },
      select: { id: true, email: true, name: true, role: true, tenantId: true, phone: true },
    });
  } else if (!user.phone && e164) {
    await db.user
      .update({
        where: { id: user.id },
        data: { phone: e164 },
      })
      .catch(() => {});
  }

  // Ensure Tenant + Workspace + ProductWorkspace ('bgos') exist cleanly for this user
  const ensured = await ensureBgosTenantAndWorkspace(user.id, { phone: e164 }).catch(() => null);
  const effectiveTenantId = ensured?.tenant?.id || user.tenantId;

  if (effectiveTenantId) {
    await db.tenant
      .update({
        where: { id: effectiveTenantId },
        data: {
          publicProfileEnabled: true,
          signupMode: 'bgos',
          ...(e164 ? { whatsappPhone: e164 } : {}),
        },
      })
      .catch(() => {});
  }

  const jwt = generateToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tenantId: effectiveTenantId || user.tenantId,
    workspaceId: (ensured as any)?.workspace?.id || null,
    avatar: null,
  });

  const forwardedHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const forwardedProto =
    request.headers.get('x-forwarded-proto') ||
    (forwardedHost?.startsWith('localhost') ? 'http' : 'https');
  const appUrl = (
    process.env.BGOS_PUBLIC_URL ||
    (forwardedHost ? `${forwardedProto}://${forwardedHost}` : getAppUrl(request))
  ).replace(/\/+$/, '');
  const oauthUrl = new URL('/api/oauth/googlebusiness', appUrl);
  oauthUrl.searchParams.set('token', jwt);
  oauthUrl.searchParams.set('returnProduct', 'bgos');
  oauthUrl.searchParams.set('originHost', appUrl);
  oauthUrl.searchParams.set('whatsappPhone', payload.phone);
  oauthUrl.searchParams.set('conciergeTenantId', payload.conciergeTenantId);

  return NextResponse.redirect(oauthUrl.toString());
}
