import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { sealHandoffTicket } from '@/lib/bgos-mobile-auth';
import { db } from '@/lib/db';
import {
  buildWhatsappDialogOAuthUrl,
  DEFAULT_WHATSAPP_TECH_PROVIDER_CONFIG_ID,
  encodeWhatsappOAuthState,
  isAllowedWhatsappOrigin,
  resolveWhatsappRedirectUri,
  validateWhatsappRedirectUri,
} from '@/lib/whatsapp/activation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/whatsapp/mobile-launch
 *
 * Called directly by the authenticated BGOS mobile app so tapping Connect
 * jumps straight to Meta's OAuth / Embedded Signup screen without loading an
 * intermediate "Verifying your BGOS session..." web page or risking 60s expiry.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request).catch(() => null);
  if (!user || !user.tenantId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (user.role === 'customer') {
    return NextResponse.json({ error: 'Business account required' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    mode?: 'coexistence' | 'cloud_api';
    flow?: 'oauth' | 'embedded';
    returnUrl?: string;
    nextPath?: string;
    origin?: string;
  };

  const mode = body.mode === 'coexistence' ? 'coexistence' : 'cloud_api';
  const flow = body.flow === 'oauth' ? 'oauth' : 'embedded';
  const returnUrl =
    typeof body.returnUrl === 'string' && body.returnUrl.startsWith('bgos://')
      ? body.returnUrl
      : 'bgos://gbp-callback';
  const nextPath =
    typeof body.nextPath === 'string' && body.nextPath.startsWith('/')
      ? body.nextPath
      : '/whatsapp-agent';

  const metaAppId = (
    process.env.NEXT_PUBLIC_META_APP_ID ||
    process.env.META_APP_ID ||
    process.env.FACEBOOK_APP_ID ||
    ''
  ).trim();

  if (!metaAppId) {
    return NextResponse.json(
      { error: 'Meta App ID is not configured on the server.' },
      { status: 500 },
    );
  }

  const embeddedConfigId = (
    process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID ||
    process.env.WHATSAPP_EMBEDDED_CONFIG_ID ||
    DEFAULT_WHATSAPP_TECH_PROVIDER_CONFIG_ID
  ).trim();

  const candidateOrigin =
    (typeof body.origin === 'string' && isAllowedWhatsappOrigin(body.origin) ? body.origin : null) ||
    (process.env.BGOS_PUBLIC_URL && isAllowedWhatsappOrigin(process.env.BGOS_PUBLIC_URL)
      ? new URL(process.env.BGOS_PUBLIC_URL).origin
      : 'https://bgos.site');

  let configuredRedirectUri: string | null = process.env.WHATSAPP_OAUTH_REDIRECT_URI
    ? validateWhatsappRedirectUri(process.env.WHATSAPP_OAUTH_REDIRECT_URI)
    : null;

  if (!configuredRedirectUri) {
    try {
      const icModel = (db as any).integrationCredential;
      if (typeof icModel?.findMany === 'function') {
        const rows = await icModel.findMany({
          where: { provider: { in: ['whatsapp', 'facebook'] }, status: 'active' },
          select: { provider: true, redirectUri: true },
        });
        if (Array.isArray(rows)) {
          for (const prov of ['whatsapp', 'facebook'] as const) {
            const match = rows.find((r: any) => r?.provider === prov && r?.redirectUri);
            const valid = match?.redirectUri ? validateWhatsappRedirectUri(match.redirectUri) : null;
            if (valid) {
              configuredRedirectUri = valid;
              break;
            }
          }
        }
      }
    } catch {
      // Fall back cleanly below
    }
  }

  const envAppOriginRaw = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://fieseros.com';
  const envAppOrigin = isAllowedWhatsappOrigin(envAppOriginRaw)
    ? new URL(envAppOriginRaw).origin
    : 'https://fieseros.com';
  const isLocalOrigin =
    candidateOrigin.startsWith('http://localhost') || candidateOrigin.startsWith('http://127.0.0.1');
  const redirectUri =
    configuredRedirectUri || resolveWhatsappRedirectUri(!isLocalOrigin ? envAppOrigin : candidateOrigin);

  // 15-minute TTL survives Meta OAuth consent + SMS OTP verification without expiring
  const handoffTicket = sealHandoffTicket(
    {
      userId: user.id,
      tenantId: user.tenantId,
      role: user.role,
      email: user.email || '',
    },
    15 * 60 * 1000,
  );

  const state = encodeWhatsappOAuthState({
    nonce: crypto.randomUUID(),
    mobile: true,
    mode,
    flow,
    returnUrl,
    returnOrigin: candidateOrigin,
    nextPath,
    handoffTicket,
  });

  const oauthUrl = buildWhatsappDialogOAuthUrl({
    appId: metaAppId,
    configId: embeddedConfigId,
    redirectUri,
    state,
    mode,
    flow,
  });

  return NextResponse.json(
    {
      ok: true,
      oauthUrl,
      state,
      redirectUri,
      mode,
      flow,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
