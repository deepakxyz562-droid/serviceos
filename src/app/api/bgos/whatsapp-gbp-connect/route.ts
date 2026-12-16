import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { generateSlug, generateToken, getAppUrl, hashPassword } from '@/lib/auth';
import { verifyWhatsappGbpConnectToken } from '@/lib/bgos/whatsapp-gbp-token';
import { randomBytes } from 'crypto';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/whatsapp-gbp-connect?token=<hmac_token>
 *
 * 1-tap bridge from BGOS WhatsApp Growth Concierge into Google Business Profile OAuth.
 * Auto-provisions (or finds) the prospect's BGOS user + tenant from their WhatsApp
 * phone number, mints a short-lived JWT, and redirects directly to
 * `/api/oauth/googlebusiness` with `whatsappPhone` + `conciergeTenantId`.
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

  const digits = payload.phone.replace(/\D/g, '');
  const syntheticEmail = `phone_${digits}@bgos.site`;
  const displayName = (payload.name || 'Business Owner').trim();

  let user = await db.user
    .findUnique({
      where: { email: syntheticEmail },
      select: { id: true, email: true, name: true, role: true, tenantId: true },
    })
    .catch(() => null);

  if (!user || !user.tenantId) {
    const baseSlug = `${generateSlug(displayName || 'business')}-${digits.slice(-4) || 'bgos'}`;
    let slug = baseSlug;
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = await db.tenant
        .findUnique({ where: { slug }, select: { id: true } })
        .catch(() => null);
      if (!exists) break;
      slug = `${baseSlug}-${randomBytes(2).toString('hex')}`;
    }

    const tenant = await db.tenant.create({
      data: {
        name: displayName === 'Business Owner' ? `Business ${digits.slice(-4)}` : displayName,
        slug,
        publicSlug: slug,
        publicProfileEnabled: true,
        signupMode: 'bgos',
        email: syntheticEmail,
        phone: payload.phone,
        product: 'bgos',
      },
      select: { id: true },
    });

    const randomPass = await hashPassword(randomBytes(24).toString('hex'));
    if (!user) {
      user = await db.user.create({
        data: {
          email: syntheticEmail,
          name: displayName,
          passwordHash: randomPass,
          role: 'owner',
          tenantId: tenant.id,
        },
        select: { id: true, email: true, name: true, role: true, tenantId: true },
      });
    } else {
      user = await db.user.update({
        where: { id: user.id },
        data: { tenantId: tenant.id },
        select: { id: true, email: true, name: true, role: true, tenantId: true },
      });
    }
  }

  const jwt = generateToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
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
